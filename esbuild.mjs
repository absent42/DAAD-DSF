import * as esbuild from 'esbuild'

const watch = process.argv.includes('--watch')

const extension = {
  entryPoints: ['src/extension/activate.ts'],
  bundle: true,
  outfile: 'dist/extension.js',
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['vscode'],
  sourcemap: true,
  minify: !watch,
}

const webview = {
  entryPoints: ['src/webview/main.ts'],
  bundle: true,
  outfile: 'dist/webview.js',
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  sourcemap: true,
  minify: !watch,
}

if (watch) {
  for (const cfg of [extension, webview]) {
    const ctx = await esbuild.context(cfg)
    await ctx.watch()
  }
  console.log('watching')
} else {
  await Promise.all([esbuild.build(extension), esbuild.build(webview)])
  console.log('built')
}
