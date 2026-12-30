package audio

import (
	"bufio"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
)

const (
	cacheMagic      = "MXVA"
	cacheVersion    = uint32(1)
	cacheHeaderSize = 4 + 4*5 // magic(4) + version, fps, frameCount, waveformLen, spectrumLen
	cacheBufSize    = 256 * 1024
)

// AnalyzeCached behaves like Analyze but caches results on disk under the user's
// cache directory (os.UserCacheDir()/mixvis/analysis). The cache key includes the
// audio file's absolute path, size, modification time, and analysis parameters.
// Cache read/write failures fall back transparently to fresh analysis.
func AnalyzeCached(audioPath string, fps int) (frames []FrameData, cacheHit bool, err error) {
	if audioPath == "" {
		return nil, false, errors.New("audio path is empty")
	}
	if fps <= 0 {
		return nil, false, fmt.Errorf("fps must be > 0, got %d", fps)
	}
	cacheRoot, err := os.UserCacheDir()
	if err != nil {
		frames, err = Analyze(audioPath, fps)
		return frames, false, err
	}
	cacheDir := filepath.Join(cacheRoot, "mixvis", "analysis")
	return analyzeCachedInDir(cacheDir, audioPath, fps)
}

func analyzeCachedInDir(cacheDir, audioPath string, fps int) ([]FrameData, bool, error) {
	key, err := cacheKey(audioPath, fps)
	if err != nil {
		// Fall back to Analyze so callers get the normal ffmpeg/stat error.
		frames, aErr := Analyze(audioPath, fps)
		return frames, false, aErr
	}

	cachePath := filepath.Join(cacheDir, key+".bin")
	if frames, err := loadAnalysisCache(cachePath, fps); err == nil {
		return frames, true, nil
	}

	frames, err := Analyze(audioPath, fps)
	if err != nil {
		return nil, false, err
	}

	// Best-effort write; caching must never fail an analysis run.
	_ = saveAnalysisCache(cachePath, fps, frames)
	return frames, false, nil
}

func cacheKey(audioPath string, fps int) (string, error) {
	absPath, err := filepath.Abs(audioPath)
	if err != nil {
		return "", err
	}
	info, err := os.Stat(absPath)
	if err != nil {
		return "", err
	}

	h := sha256.New()
	_, _ = fmt.Fprintf(h, "v=%d\npath=%s\nsize=%d\nmtime=%d\nfps=%d\nsr=%d\nfft=%d\nbins=%d\n"+
		"bands=%g,%g,%g,%g,%g,%g\ntau=%g,%g,%g,%g\nbeat=%g,%g,%g,%g,%g\n",
		cacheVersion, absPath, info.Size(), info.ModTime().UnixNano(), fps, sampleRate, fftSize, waveformBins,
		bassLowHz, bassHighHz, midLowHz, midHighHz, highLowHz, highHighHz,
		attackTau, decayTau, peakDecayTau, beatDecayTau,
		beatWindowS, beatCooldown, beatStdMult, minPeakFloor, minFluxFloor)
	return hex.EncodeToString(h.Sum(nil)), nil
}

func saveAnalysisCache(path string, fps int, frames []FrameData) error {
	wfLen := 0
	spLen := 0
	if len(frames) > 0 {
		wfLen = len(frames[0].Waveform)
		spLen = len(frames[0].Spectrum)
		for i := range frames {
			if len(frames[i].Waveform) != wfLen || len(frames[i].Spectrum) != spLen {
				return fmt.Errorf("inconsistent waveform/spectrum length at frame %d", i)
			}
		}
	}

	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}

	tmp, err := os.CreateTemp(dir, ".tmp-*")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	bw := bufio.NewWriterSize(tmp, cacheBufSize)
	if err := writeAnalysisCache(bw, fps, wfLen, spLen, frames); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := bw.Flush(); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmpPath, path); err != nil {
		return err
	}
	cleanup = false
	return nil
}

func writeAnalysisCache(w io.Writer, fps, wfLen, spLen int, frames []FrameData) error {
	var hdr [cacheHeaderSize]byte
	copy(hdr[0:4], cacheMagic)
	binary.LittleEndian.PutUint32(hdr[4:8], cacheVersion)
	binary.LittleEndian.PutUint32(hdr[8:12], uint32(fps))
	binary.LittleEndian.PutUint32(hdr[12:16], uint32(len(frames)))
	binary.LittleEndian.PutUint32(hdr[16:20], uint32(wfLen))
	binary.LittleEndian.PutUint32(hdr[20:24], uint32(spLen))
	if _, err := w.Write(hdr[:]); err != nil {
		return err
	}

	recBytes := 8*8 + 4*wfLen + 4*spLen
	buf := make([]byte, recBytes)
	for i := range frames {
		f := &frames[i]
		off := 0
		binary.LittleEndian.PutUint64(buf[off:], math.Float64bits(f.Bass))
		off += 8
		binary.LittleEndian.PutUint64(buf[off:], math.Float64bits(f.Mid))
		off += 8
		binary.LittleEndian.PutUint64(buf[off:], math.Float64bits(f.High))
		off += 8
		binary.LittleEndian.PutUint64(buf[off:], math.Float64bits(f.RMS))
		off += 8
		binary.LittleEndian.PutUint64(buf[off:], math.Float64bits(f.Beat))
		off += 8
		binary.LittleEndian.PutUint64(buf[off:], math.Float64bits(f.RawBass))
		off += 8
		binary.LittleEndian.PutUint64(buf[off:], math.Float64bits(f.RawRMS))
		off += 8
		binary.LittleEndian.PutUint64(buf[off:], math.Float64bits(f.BroadPeak))
		off += 8
		for _, v := range f.Waveform {
			binary.LittleEndian.PutUint32(buf[off:], math.Float32bits(v))
			off += 4
		}
		for _, v := range f.Spectrum {
			binary.LittleEndian.PutUint32(buf[off:], math.Float32bits(v))
			off += 4
		}
		if _, err := w.Write(buf); err != nil {
			return err
		}
	}
	return nil
}

func loadAnalysisCache(path string, expectedFPS int) ([]FrameData, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()

	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	if info.Size() < cacheHeaderSize {
		return nil, errors.New("cache file truncated")
	}

	br := bufio.NewReaderSize(f, cacheBufSize)
	return readAnalysisCache(br, info.Size(), expectedFPS)
}

func readAnalysisCache(r io.Reader, fileSize int64, expectedFPS int) ([]FrameData, error) {
	var hdr [cacheHeaderSize]byte
	if _, err := io.ReadFull(r, hdr[:]); err != nil {
		return nil, err
	}
	if string(hdr[0:4]) != cacheMagic {
		return nil, errors.New("invalid cache magic")
	}
	if ver := binary.LittleEndian.Uint32(hdr[4:8]); ver != cacheVersion {
		return nil, fmt.Errorf("cache version mismatch: got %d, want %d", ver, cacheVersion)
	}
	if fps := int(binary.LittleEndian.Uint32(hdr[8:12])); fps != expectedFPS {
		return nil, fmt.Errorf("cache fps mismatch: got %d, want %d", fps, expectedFPS)
	}

	n := int(binary.LittleEndian.Uint32(hdr[12:16]))
	wfLen := int(binary.LittleEndian.Uint32(hdr[16:20]))
	spLen := int(binary.LittleEndian.Uint32(hdr[20:24]))
	recBytes := int64(8*8 + 4*wfLen + 4*spLen)
	wantSize := int64(cacheHeaderSize) + int64(n)*recBytes
	if fileSize != wantSize {
		return nil, fmt.Errorf("cache size mismatch: got %d, want %d", fileSize, wantSize)
	}
	if n == 0 {
		return nil, nil
	}

	frames := make([]FrameData, n)
	var waveBuf, specBuf []float32
	if wfLen > 0 {
		waveBuf = make([]float32, n*wfLen)
	}
	if spLen > 0 {
		specBuf = make([]float32, n*spLen)
	}

	buf := make([]byte, recBytes)
	for i := 0; i < n; i++ {
		if _, err := io.ReadFull(r, buf); err != nil {
			return nil, err
		}
		off := 0
		fd := &frames[i]
		fd.Bass = math.Float64frombits(binary.LittleEndian.Uint64(buf[off:]))
		off += 8
		fd.Mid = math.Float64frombits(binary.LittleEndian.Uint64(buf[off:]))
		off += 8
		fd.High = math.Float64frombits(binary.LittleEndian.Uint64(buf[off:]))
		off += 8
		fd.RMS = math.Float64frombits(binary.LittleEndian.Uint64(buf[off:]))
		off += 8
		fd.Beat = math.Float64frombits(binary.LittleEndian.Uint64(buf[off:]))
		off += 8
		fd.RawBass = math.Float64frombits(binary.LittleEndian.Uint64(buf[off:]))
		off += 8
		fd.RawRMS = math.Float64frombits(binary.LittleEndian.Uint64(buf[off:]))
		off += 8
		fd.BroadPeak = math.Float64frombits(binary.LittleEndian.Uint64(buf[off:]))
		off += 8

		if wfLen > 0 {
			wf := waveBuf[i*wfLen : (i+1)*wfLen]
			for j := 0; j < wfLen; j++ {
				wf[j] = math.Float32frombits(binary.LittleEndian.Uint32(buf[off:]))
				off += 4
			}
			fd.Waveform = wf
		}
		if spLen > 0 {
			sp := specBuf[i*spLen : (i+1)*spLen]
			for j := 0; j < spLen; j++ {
				sp[j] = math.Float32frombits(binary.LittleEndian.Uint32(buf[off:]))
				off += 4
			}
			fd.Spectrum = sp
		}
	}
	return frames, nil
}
