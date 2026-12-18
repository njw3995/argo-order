import { defineConfig } from 'wxt';
import { hostPatterns } from './src/vendors';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Argo Order',
    permissions: ['storage', 'unlimitedStorage', 'scripting', 'clipboardWrite', 'offscreen', 'activeTab'],
    host_permissions: hostPatterns,
    minimum_chrome_version: '148',
    icons: { 16: 'icon.png', 32: 'icon.png', 48: 'icon.png', 128: 'icon-128.png' },
    action: { default_icon: 'icon.png' },
    commands: {
      add: { suggested_key: { default: 'Alt+A' }, description: 'Add the part on this page' },
      quick: { suggested_key: { default: 'Alt+Q' }, description: 'Open or close the Quick Cart on this page' },
      panel: { suggested_key: { default: 'Alt+O' }, description: 'Open or close your full order on this page' },
      reload: { description: 'Reload the Google Sheet you are on' },
      bubble: { suggested_key: { default: 'Alt+B' }, description: 'Show or hide the bubble' },
    },
    web_accessible_resources: [{ resources: ['panel.html', 'chunks/*', 'assets/*'], matches: ['<all_urls>'], use_dynamic_url: true }],
  },
});
