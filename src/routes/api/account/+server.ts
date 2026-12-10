import { json, text } from '@sveltejs/kit';
import { lichessSignInUrl } from '#lib/server/account.ts';
import { syncer } from '#lib/server/syncer.ts';

export function GET() {
	return json(syncer.status());
}

export async function POST({ request, url }) {
	const body = await request.json();
	try {
		if (body.action === 'sign-in') return json({ url: lichessSignInUrl(url.origin, body.here ? '/profile' : undefined) });
		if (body.action === 'sync') await syncer.sync();
		else if (body.action === 'sign-out') await syncer.signOut();
		else if (body.action === 'sign-out-device') await syncer.signOutDevice(String(body.id));
		else if (body.action === 'delete-account') await syncer.deleteAccount();
		else return text('Unknown action', { status: 400 });
		return json(syncer.status());
	} catch (error) {
		return text((error as Error).message, { status: 502 });
	}
}
