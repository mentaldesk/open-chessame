<script lang="ts">
	import { onMount } from 'svelte';

	const DISMISSED = 'update-dismissed';
	let version = $state<string | null>(null);

	onMount(() => {
		void window.desktop?.update().then((latest) => {
			if (latest && globalThis.localStorage?.getItem(DISMISSED) !== latest) version = latest;
		});
	});

	function dismiss() {
		if (version) globalThis.localStorage?.setItem(DISMISSED, version);
		version = null;
	}
</script>

{#if version}
	<div class="update" role="status">
		<span>Open Chessame {version} is out.</span>
		<a class="button primary" href="https://open.chessame.net/download" target="_blank" rel="noreferrer">Download</a>
		<a href="https://open.chessame.net/download/releases#v{version}" target="_blank" rel="noreferrer">What's new</a>
		<button onclick={dismiss}>Not now</button>
	</div>
{/if}

<style>
	.update {
		position: relative;
		display: flex;
		flex-wrap: wrap;
		gap: 6px 14px;
		align-items: center;
		justify-content: center;
		padding: 7px 16px;
		background: rgb(63 182 196 / 0.16);
		border-bottom: 1px solid var(--line);
		font-size: 14px;
	}
	.button,
	button {
		font-size: 13px;
		padding: 3px 10px;
	}
</style>
