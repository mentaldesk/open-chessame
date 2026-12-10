import { text } from '@sveltejs/kit';
import { syncer } from '#lib/server/syncer.ts';

export async function GET() {
	try {
		const exported = await syncer.export();
		const day = new Date().toISOString().slice(0, 10);
		return new Response(exported.body, {
			headers: { 'Content-Type': 'application/x-ndjson', 'Content-Disposition': `attachment; filename="open-chessame-${day}.ndjson"` },
		});
	} catch (error) {
		return text((error as Error).message, { status: 502 });
	}
}
