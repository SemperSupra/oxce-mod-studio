// Separate signed WIT contract; not a silent ABI substitution for u32 v0.1.0.
export function add(a,b) { return (a+b)|0; }
export function greet(name) { return "Hello, "+name+"!"; }
