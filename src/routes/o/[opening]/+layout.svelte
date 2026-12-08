<script lang="ts">
	import { page } from '$app/state';

	let { children } = $props();
</script>

<!-- The pages copy their course into state when they mount, so moving to another opening, line or guardian has to mount them again. -->
{#key [page.params.opening, page.url.searchParams.get('line'), page.url.searchParams.get('guardian')].join(' ')}{@render children()}{/key}
