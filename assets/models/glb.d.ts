// A `.glb` import is its URL (Bun's file loader): bundled and hashed by `bun build`, served by the dev server.
declare module '*.glb' {
  const url: string;
  export default url;
}
