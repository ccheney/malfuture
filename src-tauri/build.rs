fn main() {
    println!("cargo:rerun-if-env-changed=MALFUTURE_BUNDLE_LOCALE");
    tauri_build::build();
}
