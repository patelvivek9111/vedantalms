import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// The app is the website's own screens, so it is built with the website's own tools and libraries.
const here = path.dirname(fileURLToPath(import.meta.url));
const frontend = path.resolve(here, '../frontend');
const requireFrontend = createRequire(path.join(frontend, 'package.json'));
const load = (name) => import(requireFrontend.resolve(name)).then((m) => m.default ?? m);

const react = await load('@vitejs/plugin-react');
const tailwind = await load('tailwindcss');
const autoprefixer = await load('autoprefixer');
const tailwindConfig = (await import('../frontend/tailwind.config.js')).default;
const { default: websiteConfig } = await import('../frontend/vite.config.ts');

/** Website files that the app replaces or wraps. The website never sees these. */
const overrides = Object.fromEntries(
  [
    'utils/authToken.ts',
    'utils/institutionSession.ts',
    'utils/printCoursePageRegion.ts',
    'services/institutionDirectory.ts',
    'services/ssoRedirect.ts',
    'components/files/previews/PdfPreview.tsx',
    'components/safety/ReportContent.tsx',
    'components/account/AppSettings.tsx',
    'pages/LandingPage.tsx',
    'pages/Signup.tsx',
  ].map((file) => [path.join(frontend, 'src', file), path.join(here, 'src/overrides', path.basename(file))])
);

const appOverrides = {
  name: 'mysl8te-app-overrides',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (!importer) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    const replacement = resolved && overrides[resolved.id.split('?')[0]];
    // A replacement may still read the website's own file.
    if (!replacement || importer.split('?')[0] === replacement) return null;
    return replacement;
  },
};

const DEFAULT_API = 'https://vedantalms-backend.onrender.com';
const api = (process.env.VITE_API_URL || DEFAULT_API).replace(/\/$/, '');
process.env.VITE_API_URL = api;
process.env.VITE_APP_PUBLIC_URL ||= 'https://mysl8te.com';
process.env.VITE_APP_CSP_API = `${api} ${api.replace(/^http/, 'ws')}${process.env.VITE_APP_TOUR ? ' http://localhost:5066' : ''}`;

export default {
  root: here,
  envDir: frontend,
  publicDir: path.join(frontend, 'public'),
  plugins: [appOverrides, react()],
  css: {
    postcss: {
      plugins: [
        tailwind({
          ...tailwindConfig,
          content: [path.join(frontend, 'src/**/*.{js,ts,jsx,tsx}'), path.join(here, 'src/**/*.{ts,tsx}')],
        }),
        autoprefixer(),
      ],
    },
  },
  resolve: {
    ...websiteConfig.resolve,
    alias: [
      ...Object.entries(websiteConfig.resolve.alias).map(([find, replacement]) => ({ find, replacement })),
      { find: '@web', replacement: path.join(frontend, 'src') },
      // One copy of each shared library, the website's.
      ...['react', 'react-dom', 'react-router-dom', 'axios', 'lucide-react', 'react-toastify'].map((name) => ({
        find: new RegExp(`^${name}(?=/|$)`),
        replacement: path.join(frontend, 'node_modules', name),
      })),
    ],
  },
  build: { ...websiteConfig.build, outDir: path.join(here, 'dist'), emptyOutDir: true, target: 'safari16' },
  server: { port: 3100, fs: { allow: [path.resolve(here, '..')] } },
};
