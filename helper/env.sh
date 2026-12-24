# Source this before using Go: . helper/env.sh
# It points at the portable toolchain and leaves the system settings alone.
tools="${USFLIX_TOOLS:-$HOME/usflix-tools}"
export GOROOT="$(cygpath -w "$tools/go/go")" GOPATH="$(cygpath -w "$tools/gopath")"
export GOCACHE="$(cygpath -w "$tools/gocache")" GOTOOLCHAIN=local
export PATH="$tools/go/go/bin:$tools/ffmpeg:$PATH"
