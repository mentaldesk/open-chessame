<script lang="ts">
	interface Props {
		title: string;
		id: string;
		side: 'white' | 'black';
		here: 'study' | 'learn' | 'spar';
	}
	let { title, id, side, here }: Props = $props();

	const pages = $derived([
		{ key: 'study', label: 'Study', href: `/o/${id}` },
		{ key: 'learn', label: 'Learn', href: `/o/${id}/learn?side=${side}` },
		{ key: 'spar', label: 'Spar', href: `/o/${id}/spar?side=${side}` }
	]);
</script>

<div class="head">
	<h1>{title}</h1>
	<div class="tabs" role="navigation" aria-label="This opening">
		{#each pages as p (p.key)}
			<a class="button" href={p.href} aria-current={p.key === here ? 'page' : undefined}>{p.label}</a>
		{/each}
	</div>
</div>

<style>
	.head {
		display: flex;
		gap: 12px;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		margin-bottom: 4px;
	}
	h1 {
		margin: 0;
	}
	.tabs {
		display: flex;
	}
	.tabs a {
		border-radius: 0;
		margin-left: -1px;
		font-size: 14px;
	}
	.tabs a:first-child {
		border-radius: 6px 0 0 6px;
		margin-left: 0;
	}
	.tabs a:last-child {
		border-radius: 0 6px 6px 0;
	}
	.tabs a[aria-current='page'] {
		background: var(--ink);
		color: var(--bg);
		border-color: var(--ink);
	}
</style>
