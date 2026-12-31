package encoder

import (
	"slices"
	"testing"
)

func TestBuildArgsFastMode(t *testing.T) {
	cases := []struct {
		name       string
		opts       Options
		wantSub    []string
		wantNoFlag string
	}{
		{
			name:    "libx264_default",
			opts:    Options{Codec: "libx264", Fast: false},
			wantSub: []string{"-preset", "medium", "-crf", "18", "-b:a", "320k", "-movflags", "+faststart"},
		},
		{
			name:       "libx264_fast",
			opts:       Options{Codec: "libx264", Fast: true},
			wantSub:    []string{"-preset", "ultrafast", "-crf", "28", "-b:a", "128k"},
			wantNoFlag: "+faststart",
		},
		{
			name:       "videotoolbox_fast",
			opts:       Options{Codec: "h264_videotoolbox", Fast: true},
			wantSub:    []string{"-c:v", "h264_videotoolbox", "-q:v", "45", "-b:a", "128k"},
			wantNoFlag: "+faststart",
		},
		{
			name:       "nvenc_fast",
			opts:       Options{Codec: "h264_nvenc", Fast: true},
			wantSub:    []string{"-c:v", "h264_nvenc", "-preset", "p1", "-cq", "28", "-b:a", "128k"},
			wantNoFlag: "+faststart",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			args, err := buildArgs("in.flac", "out.mp4", 960, 540, 30, 0, 0, tc.opts)
			if err != nil {
				t.Fatalf("buildArgs: %v", err)
			}
			for _, w := range tc.wantSub {
				if !slices.Contains(args, w) {
					t.Errorf("expected arg %q in %v", w, args)
				}
			}
			if tc.wantNoFlag != "" && slices.Contains(args, tc.wantNoFlag) {
				t.Errorf("did not expect arg %q in %v", tc.wantNoFlag, args)
			}
		})
	}
}

func TestFastCodec(t *testing.T) {
	cases := []struct{ goos, want string }{
		{"darwin", "h264_videotoolbox"},
		{"linux", DefaultCodec},
		{"windows", DefaultCodec},
	}
	for _, c := range cases {
		t.Run(c.goos, func(t *testing.T) {
			if got := FastCodec(c.goos); got != c.want {
				t.Fatalf("FastCodec(%q) = %q, want %q", c.goos, got, c.want)
			}
		})
	}
}
