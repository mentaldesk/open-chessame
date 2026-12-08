<script lang="ts">
	import { onMount } from 'svelte';

	let dialog = $state<HTMLDialogElement>();
	const released =
		__RELEASED__ && new Date(__RELEASED__).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

	export function open() {
		dialog?.showModal();
	}

	onMount(() => window.desktop?.onAbout(open));
</script>

<dialog bind:this={dialog} aria-labelledby="about-title">
	<h2 id="about-title">Open Chessame</h2>
	<p>Version {__VERSION__}</p>
	{#if released}<p>Released {released}</p>{/if}
	<p><a href="https://open.chessame.net/download/releases#v{__VERSION__}" target="_blank" rel="noreferrer">What's new</a></p>
	<p><a href="https://github.com/mentaldesk/open-chessame" target="_blank" rel="noreferrer">Source code</a>, under the AGPL-3.0</p>
	<button onclick={() => dialog?.close()}>Close</button>
</dialog>

<style>
	dialog {
		min-width: 260px;
		padding: 20px 28px;
		background: var(--solid);
		color: var(--ink);
		border: 1px solid var(--line);
		border-radius: 12px;
		box-shadow: 0 12px 32px rgb(0 0 0 / 0.5);
		text-align: center;
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 0.5);
	}
	h2 {
		justify-content: center;
		margin-bottom: 12px;
	}
	p {
		margin: 0 0 6px;
		color: var(--muted);
	}
	button {
		margin-top: 12px;
	}
</style>
