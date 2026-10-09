;; JSON ABI: alloc(length), run_json(pointer,length) -> (output_length << 32 | output_pointer)
;; Return the approved input JSON without accessing filesystem, network or host imports.
(module
 (memory (export "memory") 16 1024)
 (func (export "alloc") (param i32) (result i32) (i32.const 0))
 (func (export "run_json") (param $ptr i32) (param $len i32) (result i64)
  (i64.or (i64.shl (i64.extend_i32_u (local.get $len)) (i64.const 32)) (i64.extend_i32_u (local.get $ptr))))
)
