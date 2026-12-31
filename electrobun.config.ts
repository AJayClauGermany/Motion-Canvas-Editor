import type {ElectrobunConfig} from 'electrobun';

// Desktop shell (Electrobun 2, built by Hutch). See docs/desktop-shell.md.
//
// The release workflow sets these (docs/releases.md); a local build has none:
//   MCE_VERSION            version shown in the app and written to the update metadata
//   MCE_RELEASE_BASE_URL   folder the installed app looks for updates in; without it, updates are off
//   ELECTROBUN_DEVELOPER_ID  macOS signing identity, `-` for an ad-hoc signature
export default {
  app: {
    name: 'Motion Canvas Editor',
    identifier: 'dev.motioncanvaseditor.app',
    version: process.env.MCE_VERSION || '0.0.1',
  },
  build: {
    mainProcess: 'bun',
    bun: {
      entrypoint: 'shell/main.ts',
    },
    // The web editor is built by Vite (`bun run build`) and shipped unchanged:
    // dist/ becomes views://editor/ inside the app bundle.
    copy: {
      dist: 'views/editor',
    },
    watchIgnore: ['dist/**'],
    // Kept apart from the repo's own artifacts/ (screenshots, e2e output).
    artifactFolder: 'artifacts/desktop',
    // System webview everywhere: WKWebView, WebView2, WebKitGTK.
    // `expanded` ships the app itself instead of a self-extractor, so the first
    // launch does not have to replace its own (ad-hoc signed) bundle.
    mac: {bundleCEF: false, bundleMode: 'expanded', codesign: !!process.env.ELECTROBUN_DEVELOPER_ID},
    linux: {bundleCEF: false},
    win: {bundleCEF: false},
  },
  release: {
    baseUrl: process.env.MCE_RELEASE_BASE_URL || '',
  },
  scripts: {
    // Refuses to package when the web build (dist/) is missing.
    preBuild: './shell/prebuild.ts',
  },
} satisfies ElectrobunConfig;
