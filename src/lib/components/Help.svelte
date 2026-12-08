<script lang="ts">
	let { onabout }: { onabout: () => void } = $props();
	let menu = $state<HTMLDetailsElement>();

	const close = () => menu && (menu.open = false);
</script>

<svelte:window
	onclick={(event) => !menu?.contains(event.target as Node) && close()}
	onkeydown={(event) => event.key === 'Escape' && close()}
/>

<details class="help" bind:this={menu}>
	<summary><img src="/theme/icons/help.webp" alt="" />Help</summary>
	<div class="menu">
		<a href="https://open.chessame.net/docs" target="_blank" rel="noreferrer" onclick={close}>Documentation</a>
		<a href="https://open.chessame.net/tutorials" target="_blank" rel="noreferrer" onclick={close}>Tutorials</a>
		<button onclick={() => (close(), onabout())}>About Open Chessame</button>
	</div>
</details>

<style>
	.help {
		position: relative;
	}
	summary {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 4px 8px;
		border-radius: 8px;
		color: var(--muted);
		cursor: pointer;
		list-style: none;
	}
	summary:hover,
	.help[open] summary {
		color: var(--ink);
	}
	summary:focus-visible {
		outline: 2px solid var(--variant);
		outline-offset: 2px;
	}
	summary img {
		width: 26px;
		height: 26px;
		object-fit: contain;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	.menu {
		position: absolute;
		right: 0;
		top: calc(100% + 6px);
		z-index: 10;
		min-width: 160px;
		padding: 4px;
		background: var(--solid);
		border: 1px solid var(--line);
		border-radius: 8px;
		box-shadow: 0 6px 18px rgb(0 0 0 / 0.45);
	}
	.menu a {
		color: var(--ink);
	}
	.menu button {
		display: block;
		width: 100%;
		padding: 4px 8px;
		border: none;
		border-radius: 8px;
		background: none;
		text-align: left;
		white-space: nowrap;
	}
	.menu a:hover,
	.menu button:hover {
		background: var(--hover);
	}
</style>
