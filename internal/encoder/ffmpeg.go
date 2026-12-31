package encoder

import (
	"fmt"
	"io"
	"os"
	"os/exec"
)

// DefaultCodec is the default software H.264 encoder.
const DefaultCodec = "libx264"

// FastCodec returns the default encoder for --fast renders on the given GOOS:
// the VideoToolbox hardware encoder on macOS, otherwise DefaultCodec.
func FastCodec(goos string) string {
	if goos == "darwin" {
		return "h264_videotoolbox"
	}
	return DefaultCodec
}

// SupportedCodecs lists the supported FFmpeg video encoder names.
var SupportedCodecs = []string{
	"libx264",
	"h264_videotoolbox",
	"h264_nvenc",
}

// Encoder streams raw RGBA video frames to an ffmpeg subprocess and muxes the original mix audio.
type Encoder struct {
	cmd   *exec.Cmd
	stdin io.WriteCloser
}

// Start spawns ffmpeg reading raw top-left RGBA frames from stdin and muxing audioPath into outputPath
// using DefaultCodec (libx264).
//
// audioStart/audioDuration (seconds) slice the audio for preview renders; audioDuration <= 0 means "to the end".
func Start(audioPath, outputPath string, width, height, fps int, audioStart, audioDuration float64) (*Encoder, error) {
	return StartWithCodec(audioPath, outputPath, width, height, fps, audioStart, audioDuration, DefaultCodec)
}

// Options configures ffmpeg encoding behavior.
type Options struct {
	Codec string // "libx264", "h264_videotoolbox", or "h264_nvenc"
	Fast  bool   // Favor encoding speed over quality/file size (for previews)
}

// StartWithCodec is like Start but selects a specific H.264 encoder codec
// ("libx264", "h264_videotoolbox", or "h264_nvenc").
func StartWithCodec(audioPath, outputPath string, width, height, fps int, audioStart, audioDuration float64, codec string) (*Encoder, error) {
	return StartWithOptions(audioPath, outputPath, width, height, fps, audioStart, audioDuration, Options{Codec: codec})
}

// StartWithOptions spawns ffmpeg reading raw top-left RGBA frames from stdin and muxing
// audioPath into outputPath using the provided encoding Options.
func StartWithOptions(audioPath, outputPath string, width, height, fps int, audioStart, audioDuration float64, opts Options) (*Encoder, error) {
	if opts.Codec == "" {
		opts.Codec = DefaultCodec
	}
	args, err := buildArgs(audioPath, outputPath, width, height, fps, audioStart, audioDuration, opts)
	if err != nil {
		return nil, err
	}

	cmd := exec.Command("ffmpeg", args...)
	cmd.Stderr = os.Stderr

	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, fmt.Errorf("ffmpeg stdin pipe: %w", err)
	}
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("start ffmpeg: %w", err)
	}
	return &Encoder{cmd: cmd, stdin: stdin}, nil
}

func buildArgs(audioPath, outputPath string, width, height, fps int, audioStart, _ float64, opts Options) ([]string, error) {
	codec := opts.Codec
	if codec == "" {
		codec = DefaultCodec
	}
	videoArgs, err := codecArgs(codec, opts.Fast)
	if err != nil {
		return nil, err
	}

	args := []string{
		"-y",
		// Raw RGBA video input from stdin
		"-f", "rawvideo",
		"-pix_fmt", "rgba",
		"-s", fmt.Sprintf("%dx%d", width, height),
		"-r", fmt.Sprintf("%d", fps),
		"-i", "-",
	}
	if audioStart > 0 {
		args = append(args, "-ss", fmt.Sprintf("%.6f", audioStart))
	}
	args = append(args, "-i", audioPath)
	args = append(args, videoArgs...)
	audioBitrate := "320k"
	if opts.Fast {
		audioBitrate = "128k"
	}
	args = append(args,
		"-pix_fmt", "yuv420p",
		"-c:a", "aac",
		"-b:a", audioBitrate,
		"-shortest",
	)
	if !opts.Fast {
		args = append(args, "-movflags", "+faststart")
	}
	args = append(args, outputPath)
	return args, nil
}

func codecArgs(codec string, fast bool) ([]string, error) {
	switch codec {
	case "libx264":
		if fast {
			return []string{"-c:v", "libx264", "-preset", "ultrafast", "-crf", "28"}, nil
		}
		return []string{"-c:v", "libx264", "-preset", "medium", "-crf", "18"}, nil
	case "h264_videotoolbox":
		if fast {
			return []string{"-c:v", "h264_videotoolbox", "-q:v", "45"}, nil
		}
		return []string{"-c:v", "h264_videotoolbox", "-q:v", "65"}, nil
	case "h264_nvenc":
		if fast {
			return []string{"-c:v", "h264_nvenc", "-preset", "p1", "-cq", "28"}, nil
		}
		return []string{"-c:v", "h264_nvenc", "-preset", "p4", "-cq", "19"}, nil
	default:
		return nil, fmt.Errorf("unsupported codec %q (expected libx264, h264_videotoolbox, or h264_nvenc)", codec)
	}
}

// WriteFrame writes a single width*height*4 RGBA byte buffer to ffmpeg stdin.
func (e *Encoder) WriteFrame(rgba []byte) error {
	_, err := e.stdin.Write(rgba)
	return err
}

// Close flushes stdin and waits for ffmpeg to finish muxing and exit.
func (e *Encoder) Close() error {
	closeErr := e.stdin.Close()
	waitErr := e.cmd.Wait()
	if waitErr != nil {
		return waitErr
	}
	return closeErr
}
