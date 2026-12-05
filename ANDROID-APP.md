# KASHAFF Android

The Android project is generated reproducibly with Capacitor from the existing KASHAFF web interface. The site source remains the source of truth; this packaging step does not replace the GitHub Pages site.

## Build an APK

1. Open the repository's **Actions** tab.
2. Select **Build KASHAFF Android APK** and choose **Run workflow** (or wait for a push-triggered build).
3. When the workflow succeeds, open its run and download the **KASHAFF-android-debug** artifact.
4. Extract the ZIP and install the debug APK on an Android device. Android may ask you to allow installation from that source.

## GPU / CPU selection

The Qwen explanation model now has three modes in the app/site:
- **Automatic**: tries WebGPU and falls back to CPU/WASM.
- **GPU only**: requires working WebGPU; it reports an error instead of silently pretending to use GPU.
- **CPU only**: skips WebGPU and runs the model using WASM/CPU.

This switch controls Qwen inference only. The current Stockfish 19 Lite browser build runs through WebAssembly on CPU; its GPU acceleration is not implemented by this wrapper. A separate native Stockfish build and a tested GPU backend would be required before advertising Stockfish GPU analysis.

## Important compatibility notes

- Qwen model weights and the current Stockfish engine are fetched from their configured online sources on first use; this APK packaging does not embed those large assets. First launch/model use therefore needs internet access. Browser/WebView caching may help subsequent use, but full offline operation is not guaranteed by this build.
- Android WebView WebGPU support depends on the Android version, WebView provider, and device GPU driver. The GPU-only option may be unavailable on many phones; Automatic is the recommended setting.
- The workflow produces a **debug APK**, not a Play Store-signed release. A release build needs a signing key and secure GitHub Actions secrets.
- A successful CI build proves that the APK compiled, not that every phone supports WebGPU or that performance, thermals, offline behavior, and all interactions have passed device testing.
