// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}

	interface Window {
		/** Only inside the desktop app, from `desktop/preload.cjs`. */
		desktop?: {
			/** -1 or 1 steps the zoom, 0 resets it, and no step just reads it. Resolves to the zoom factor. */
			zoom(step?: -1 | 0 | 1): Promise<number>;
			onZoom(listener: (factor: number) => void): () => void;
			/** The latest release's version, when it's newer than this copy. */
			update(): Promise<string | null>;
			onAbout(listener: () => void): () => void;
		};
	}

	/** package.json's version, set by vite.config.ts. */
	const __VERSION__: string;
	/** The date in CHANGELOG.md's heading for `__VERSION__`, such as 2026-11-28. */
	const __RELEASED__: string | null;
}

export {};
