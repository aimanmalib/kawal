// Tokens checked by the live suite and replayed offline. Chosen for their route, not their quality:
// a token with a WQIE pool, the QUSDC stable (also paired with WQIE), and WQIE itself (no route).
// No token at the recorded block trades only against QUSDC with enough depth; that route is unit-tested.
export const TOKEN_CASES = {
  direct: '0x4f8cd460ea2dbd9805b1f8b79305615b6746ae56',
  stable: '0x3f43da82ec9a4f5285f10faf1f26eca7319e5da5',
  base: '0x0087904d95bee9e5f24dc8852804b547981a9139',
} as const;
export type TokenCase = keyof typeof TOKEN_CASES;
