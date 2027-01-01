#!/bin/sh
# Compila el motor para la web (js/motor.js) y para los ensayos en Python.
# El WebAssembly va dentro de un .js para que funcione también al abrir index.html sin servidor.
set -e
cd "$(dirname "$0")"
CARGO=$(command -v cargo || echo "$HOME/.cargo/bin/cargo")
PATH="$(dirname "$CARGO"):$PATH"
cargo build --release
cargo build --release --target wasm32-unknown-unknown
{
  echo '// Generado por motor/compilar.sh a partir de motor/src. No editar.'
  printf "(typeof self !== 'undefined' ? self : globalThis).MOTOR_WASM = '"
  base64 -w0 target/wasm32-unknown-unknown/release/reconocimiento.wasm
  echo "';"
} > ../js/motor.js
ls -l ../js/motor.js
