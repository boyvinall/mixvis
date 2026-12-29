package audio

import "math"

// hannWindow returns an n-point symmetric Hann window.
func hannWindow(n int) []float64 {
	w := make([]float64, n)
	if n == 1 {
		w[0] = 1
		return w
	}
	denom := float64(n - 1)
	for i := range w {
		w[i] = 0.5 * (1 - math.Cos(2*math.Pi*float64(i)/denom))
	}
	return w
}

// fft computes an in-place iterative Cooley-Tukey radix-2 FFT.
// len(re) and len(im) must be equal and a power of two.
func fft(re, im []float64) {
	n := len(re)
	if n != len(im) || n == 0 || (n&(n-1)) != 0 {
		panic("fft: input length must be a non-zero power of two")
	}

	// Bit-reversal permutation.
	for i, j := 1, 0; i < n; i++ {
		bit := n >> 1
		for ; j&bit != 0; bit >>= 1 {
			j ^= bit
		}
		j ^= bit
		if i < j {
			re[i], re[j] = re[j], re[i]
			im[i], im[j] = im[j], im[i]
		}
	}

	// Butterfly stages.
	for size := 2; size <= n; size <<= 1 {
		half := size >> 1
		angle := -2 * math.Pi / float64(size)
		wStepRe := math.Cos(angle)
		wStepIm := math.Sin(angle)

		for start := 0; start < n; start += size {
			wRe, wIm := 1.0, 0.0
			for k := 0; k < half; k++ {
				u := start + k
				v := u + half

				tRe := wRe*re[v] - wIm*im[v]
				tIm := wRe*im[v] + wIm*re[v]

				re[v] = re[u] - tRe
				im[v] = im[u] - tIm
				re[u] += tRe
				im[u] += tIm

				wRe, wIm = wRe*wStepRe-wIm*wStepIm, wRe*wStepIm+wIm*wStepRe
			}
		}
	}
}

// fftMagnitudes computes the single-sided magnitude spectrum (0..n/2) for a real
// windowed signal using caller-provided scratch slices to avoid allocations.
func fftMagnitudes(windowed, re, im, mag []float64) {
	n := len(windowed)
	copy(re, windowed)
	clear(im)
	fft(re, im)
	half := n / 2
	for k := 0; k <= half; k++ {
		mag[k] = math.Hypot(re[k], im[k])
	}
}
