import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { readFileSync } from 'node:fs';
import { dirname, posix, resolve } from 'node:path';
import { type Plugin, defineConfig } from 'vite';
import { releaseDate } from './desktop/release-notes.ts';

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const { version } = JSON.parse(read('package.json'));

/** Vite bundles `new Worker(new URL(..., import.meta.url))` only for the browser, so this does it for the server build. */
function serverWorkers(): Plugin {
	const source = /new Worker\(new URL\((['"])(\.{1,2}\/[^'"]+)\1, import\.meta\.url\)/g;
	const placeholder = /"server-worker:([^"]+)"/g;
	return {
		name: 'server-workers',
		apply: 'build',
		applyToEnvironment: (environment) => environment.config.consumer === 'server',
		transform(code, id) {
			if (!code.includes('new Worker(new URL(')) return;
			const replaced = code.replace(source, (_, _quote, path: string) => {
				const ref = this.emitFile({ type: 'chunk', id: resolve(dirname(id), path) });
				return `new Worker(new URL("server-worker:${ref}", import.meta.url)`;
			});
			return { code: replaced, map: null };
		},
		renderChunk(code, chunk) {
			if (!code.includes('"server-worker:')) return;
			const relative = (ref: string) => `./${posix.relative(posix.dirname(chunk.fileName), this.getFileName(ref))}`;
			return { code: code.replace(placeholder, (_, ref: string) => JSON.stringify(relative(ref))), map: null };
		}
	};
}

export default defineConfig({
	plugins: [
		serverWorkers(),
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true)
			},
			adapter: adapter()
		})
	],
	define: {
		__VERSION__: JSON.stringify(version),
		__RELEASED__: JSON.stringify(releaseDate(read('CHANGELOG.md'), version))
	},
	server: { port: 5173, strictPort: true }
});
