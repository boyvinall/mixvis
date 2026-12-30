MODULE  := mixvis
BINARY  := mixvis
VERSION := $(shell git describe --tags --always --dirty 2>/dev/null || echo "dev")
LDFLAGS := -s -w -X main.version=$(VERSION)

.PHONY: help all build lint test demos previews clean

define PROMPT
	@echo
	@echo "**********************************************************"
	@echo "*"
	@echo "*   $(1)"
	@echo "*"
	@echo "**********************************************************"
	@echo
endef

#: build, lint, and test (default)
all: build lint test

#: compile for the current platform
build:
	$(call PROMPT, $@)
	go build -ldflags "$(LDFLAGS)" -o bin/$(BINARY) ./cmd/$(BINARY)

#: run all linters
lint:
	$(call PROMPT, $@)
	golangci-lint run ./...

#: run all tests
test:
	$(call PROMPT, $@)
	go test ./...

#: render all shader demo videos into demo/
demos: build
	$(call PROMPT, $@)
	./demo.sh

#: extract 320x200 shader preview images into shaders/previews/ from demo/*.mp4
previews:
	$(call PROMPT, $@)
	@mkdir -p shaders/previews
	@for yaml in demo/*.yaml; do \
		base="$$(basename "$$yaml" .yaml)"; \
		mp4="demo/$${base}.mp4"; \
		shader="$$(sed -n 's/^[[:space:]]*shader:[[:space:]]*"\([^"]*\)".*/\1/p' "$$yaml" | head -n 1)"; \
		if [ -z "$$shader" ]; then continue; fi; \
		if [ ! -f "$$mp4" ]; then echo "missing $$mp4 (run 'make demos' first)" >&2; exit 1; fi; \
		seek=12; \
		if [ "$$shader" = "black.frag" ]; then seek=1; fi; \
		out="shaders/previews/$${shader%.frag}.jpg"; \
		echo "  $$mp4 -> $$out"; \
		ffmpeg -y -ss "$$seek" -i "$$mp4" -vf "scale=320:200" -frames:v 1 -q:v 3 "$$out" >/dev/null 2>&1 || exit 1; \
	done

#: remove build artifacts and previously rendered demos/previews
clean:
	$(call PROMPT, $@)
	rm -rf bin/ dist/ demo/*.mp4 shaders/previews/*.jpg

#: print Makefile targets and short descriptions
help:
	@echo "make targets:\n"
	@awk '/^#:[[:space:]]/ { sub(/^#:[[:space:]]*/, ""); desc=$$0; next } \
		/^[[:space:]]*$$/ { next } \
		/^#/ { next } \
		/^[a-zA-Z][a-zA-Z0-9_.-]*:/ { \
			if (desc != "") { \
				split($$0, a, ":"); \
				tgt=a[1]; \
				gsub(/^[[:space:]]+|[[:space:]]+$$/, "", tgt); \
				printf "  %-18s %s\n", tgt, desc; \
				desc="" \
			} \
		}' $(firstword $(MAKEFILE_LIST))
