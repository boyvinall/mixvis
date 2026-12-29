package encoder

import (
	"encoding/binary"
	"math"
	"os"
)

// WriteTestWAV writes a mono 16-bit 44.1kHz WAV containing a 4-on-the-floor style test signal
// (110 Hz tone with a 2 Hz amplitude pulse) of the given length.
func WriteTestWAV(path string, seconds float64) error {
	const rate = 44100
	n := int(seconds * rate)
	buf := make([]byte, 44+n*2)
	copy(buf[0:], "RIFF")
	binary.LittleEndian.PutUint32(buf[4:], uint32(36+n*2))
	copy(buf[8:], "WAVEfmt ")
	binary.LittleEndian.PutUint32(buf[16:], 16)
	binary.LittleEndian.PutUint16(buf[20:], 1) // PCM
	binary.LittleEndian.PutUint16(buf[22:], 1) // mono
	binary.LittleEndian.PutUint32(buf[24:], rate)
	binary.LittleEndian.PutUint32(buf[28:], rate*2)
	binary.LittleEndian.PutUint16(buf[32:], 2)
	binary.LittleEndian.PutUint16(buf[34:], 16)
	copy(buf[36:], "data")
	binary.LittleEndian.PutUint32(buf[40:], uint32(n*2))
	for i := 0; i < n; i++ {
		t := float64(i) / rate
		env := 0.5 + 0.5*math.Cos(2*math.Pi*2*t)
		v := 0.6 * env * math.Sin(2*math.Pi*110*t)
		binary.LittleEndian.PutUint16(buf[44+i*2:], uint16(int16(v*32767)))
	}
	return os.WriteFile(path, buf, 0o644)
}
