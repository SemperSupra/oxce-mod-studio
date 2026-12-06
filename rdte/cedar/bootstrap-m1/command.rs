// Original Cedar WASI Preview 2 capability exercise: no external crates.
use std::{env,fs,process};
fn main() {
  let mode=env::args().nth(1).unwrap_or_else(||"compute".to_string());
  match mode.as_str() {
    "compute" => println!("cedar-rust-compute:{}", (13_u32*17_u32)+11),
    "read" => match fs::read_to_string("admitted.txt") {
      Ok(data) => println!("cedar-rust-file:{}",data.trim()),
      Err(error) => {eprintln!("cedar-rust-read-denied:{:?}",error.kind());process::exit(19);}
    },
    "env" => match env::var("CEDAR_WASI_TEST") {
      Ok(data) => println!("cedar-rust-env:{}",data),
      Err(_) => {eprintln!("cedar-rust-env-denied");process::exit(21);}
    },
    other => {eprintln!("cedar-rust-unknown-mode:{}",other);process::exit(23);}
  }
}
