#!/bin/sh
# Puts the speech library where the Android build looks for it: sherpa-onnx with ONNX Runtime 1.32.0 for arm64, as
# sherpa-onnx's own CI built it at 292e0172, since no release of theirs loads both models yet. Kept as a release of this
# repository, not in its history. Needs `gh`, signed in.
set -e
cd "$(dirname "$0")/../android/app/src/main"
mkdir -p jniLibs/arm64-v8a && cd jniLibs/arm64-v8a
right() {
	sha256sum --quiet -c - <<'SUMS'
2755ac5d4c7267738aa555266fb62e1af7507221c99df65cdbe27df36b879a22  libonnxruntime.so
a249a81ce842782ad9a554e8b950de2d3af9444c2a00d87b9b2428f966fdd161  libsherpa-onnx-jni.so
SUMS
}
right 2>/dev/null && exit 0
gh release download speech-292e0172 --repo Shixuuu/blocklings --clobber --pattern '*.so'
right
