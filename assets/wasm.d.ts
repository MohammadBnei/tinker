// A `.wasm` import is its URL (Bun's file loader), as for the glbs.
declare module '*.wasm' {
  const url: string;
  export default url;
}
