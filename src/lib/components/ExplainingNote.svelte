<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';

	let left = $state(0);

	$effect(() => {
		// Checks again whenever the page's data reloads, as it does after an import.
		void page.data;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let stopped = false;
		const poll = async () => {
			const was = left;
			try {
				left = (await (await fetch('/api/explaining')).json()).left;
			} catch {
				left = 0;
			}
			if (stopped) return;
			if (was && !left) await invalidateAll();
			if (left) timer = setTimeout(poll, 3000);
		};
		untrack(poll);
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});
</script>

{#if left}<span class="muted note">Explaining {left} of your mistakes in the background…</span>{/if}

<style>
	.note {
		font-size: 13px;
	}
</style>
