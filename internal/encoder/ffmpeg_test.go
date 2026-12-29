package encoder

import (
	"slices"
	"strings"
	"testing"
)

func TestBuildArgsCodecs(t *testing.T) {
	cases := []struct {
		name      string
		codec     string
		start     float64
		wantFlag  string
		wantError bool
	}{
		{name: "libx264", codec: "libx264", wantFlag: "-crf"},
		{name: "videotoolbox", codec: "h264_videotoolbox", start: 12.5, wantFlag: "-q:v"},
		{name: "nvenc", codec: "h264_nvenc", wantFlag: "-cq"},
		{name: "unsupported", codec: "vp9_magic", wantError: true},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			args, err := buildArgs("in.flac", "out.mp4", 1920, 1080, 60, tc.start, 30, tc.codec)
			if tc.wantError {
				if err == nil || !strings.Contains(err.Error(), "unsupported codec") {
					t.Fatalf("expected unsupported codec error, got %v", err)
				}
				return
			}
			if err != nil {
				t.Fatalf("buildArgs: %v", err)
			}
			if !slices.Contains(args, tc.codec) {
				t.Fatalf("args %v missing codec %q", args, tc.codec)
			}
			if !slices.Contains(args, tc.wantFlag) {
				t.Fatalf("args %v missing flag %q", args, tc.wantFlag)
			}
			hasSS := slices.Contains(args, "-ss")
			if tc.start > 0 && !hasSS {
				t.Fatalf("expected -ss when start=%v, got %v", tc.start, args)
			}
			if tc.start == 0 && hasSS {
				t.Fatalf("unexpected -ss when start=0, got %v", args)
			}
		})
	}
}
