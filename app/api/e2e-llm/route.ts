import { NextResponse } from 'next/server';
import { LlmGatewayConfigError, createLlmClient } from '@/lib/llm';

// A gated test fixture for the acceptance lane, not a product route and not a
// domain extension point: the browser cannot reach the server-only gateway
// client, so the lane calls it through here. It answers 404 unless the server
// was started with E2E_GATEWAY_PROBE=1, and it names no gateway variable and
// no provider key: the client reads its own configuration on each call, and a
// missing one surfaces as the typed error.
export async function GET() {
  if (process.env['E2E_GATEWAY_PROBE'] !== '1') return new NextResponse(null, { status: 404 });
  try {
    const { text } = await createLlmClient().complete({
      model: 'acceptance-probe',
      messages: [{ role: 'user', content: 'Say hello.' }],
    });
    return NextResponse.json({ text });
  } catch (error) {
    if (error instanceof LlmGatewayConfigError) {
      return NextResponse.json({ error: { name: error.name, variable: error.variable } });
    }
    throw error;
  }
}
