#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

LIMIT=0
AUDIO_SRC="./retro-breaks/beats.flac"
EXTRA_ARGS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --limit|-n)
      LIMIT="$2"
      shift 2
      ;;
    --audio)
      AUDIO_SRC="$2"
      shift 2
      ;;
    --)
      shift
      EXTRA_ARGS+=("$@")
      break
      ;;
    *)
      EXTRA_ARGS+=("$1")
      shift
      ;;
  esac
done

if [[ ! -x ./bin/mixvis ]]; then
  echo "Building bin/mixvis..."
  make build
fi

if [[ -z "${CODEC:-}" ]]; then
  if [[ "$(uname -s)" == "Darwin" ]]; then
    CODEC="h264_videotoolbox"
  else
    CODEC="libx264"
  fi
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

# Trim a 24s audio clip once so Stage 0 doesn't re-decode the full mix for every shader.
AUDIO_CLIP="$AUDIO_SRC"
if command -v ffmpeg >/dev/null 2>&1 && [[ -f "$AUDIO_SRC" ]]; then
  AUDIO_CLIP="$TMP_DIR/demo_24s.wav"
  echo "Preparing 24s audio clip from $AUDIO_SRC..."
  ffmpeg -y -i "$AUDIO_SRC" -t 24 -c:a pcm_s16le "$AUDIO_CLIP" >/dev/null 2>&1
fi

YAMLS=(demo/*.yaml)
if [[ ${#YAMLS[@]} -eq 0 ]]; then
  echo "No YAML files found in demo/" >&2
  exit 1
fi

COUNT=0
TOTAL=${#YAMLS[@]}
if [[ "$LIMIT" -gt 0 && "$LIMIT" -lt "$TOTAL" ]]; then
  TOTAL="$LIMIT"
fi

echo "Rendering $TOTAL shader demo video(s) (codec=$CODEC, fast, pbo)..."
for yaml_file in "${YAMLS[@]}"; do
  if [[ "$LIMIT" -gt 0 && "$COUNT" -ge "$LIMIT" ]]; then
    break
  fi
  COUNT=$((COUNT + 1))
  base="$(basename "$yaml_file" .yaml)"
  out_mp4="$SCRIPT_DIR/demo/${base}.mp4"
  tmp_yaml="$TMP_DIR/${base}.yaml"

  sed \
    -e "s|audio: \".*\"|audio: \"$AUDIO_CLIP\"|" \
    -e "s|output: \".*\"|output: \"$out_mp4\"|" \
    "$yaml_file" > "$tmp_yaml"

  echo "[$COUNT/$TOTAL] $base -> demo/${base}.mp4"
  ./bin/mixvis \
    --config "$tmp_yaml" \
    --codec "$CODEC" \
    --fast \
    --pbo \
    "${EXTRA_ARGS[@]+"${EXTRA_ARGS[@]}"}"
  echo ""
done

echo "Done! Rendered $COUNT video(s) into demo/."
