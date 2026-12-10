import { describe, expect, it } from 'vitest';
import { decide } from './ai-buyers.service.js';
import { GeminiProvider } from './ai-provider.js';
import { unverifiedClaims } from './assistant.service.js';

describe('AI buyer decision rules', () => {
  it('accepts within tolerance, counters, then declines after the allowed rounds', () => {
    expect(
      decide({
        style: 'BALANCED',
        difficulty: 1,
        offeredUnit: 1060,
        targetUnit: 1000,
        countersSoFar: 0,
      }),
    ).toEqual({ decision: 'ACCEPT' });
    expect(
      decide({
        style: 'BALANCED',
        difficulty: 1,
        offeredUnit: 2000,
        targetUnit: 1000,
        countersSoFar: 0,
      }),
    ).toEqual({ decision: 'COUNTER', targetUnit: 1900 });
    expect(
      decide({
        style: 'BALANCED',
        difficulty: 1,
        offeredUnit: 2000,
        targetUnit: 1000,
        countersSoFar: 2,
      }),
    ).toEqual({ decision: 'DECLINE' });
  });

  it('harder buyers have less tolerance and never ask above the offer', () => {
    expect(
      decide({
        style: 'FIRM',
        difficulty: 3,
        offeredUnit: 1010,
        targetUnit: 1000,
        countersSoFar: 0,
      }).decision,
    ).toBe('COUNTER');
    const r = decide({
      style: 'FLEXIBLE',
      difficulty: 1,
      offeredUnit: 1200,
      targetUnit: 1000,
      countersSoFar: 0,
    });
    expect(r).toEqual({ decision: 'COUNTER', targetUnit: 1104 });
  });
});

describe('unverified certification claims', () => {
  it('flags certifications the product does not hold', () => {
    expect(unverifiedClaims('Certified HACCP and USDA organic coffee', ['HACCP'])).toEqual([
      'organic',
      'USDA',
    ]);
    expect(unverifiedClaims('Premium robusta from Dak Lak', [])).toEqual([]);
  });
});

describe('Gemini provider', () => {
  it('sends the key in a header, data as delimited context, and reads the answer', async () => {
    let url = '';
    let init: RequestInit | undefined;
    const fake = (async (u: string, i: RequestInit) => {
      url = u;
      init = i;
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Hello' }] } }],
          usageMetadata: { totalTokenCount: 42 },
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const g = new GeminiProvider('test-key-1234567890', 'gemini-test', fake);
    const r = await g.generate({
      task: 'COACH',
      system: 'rules',
      messages: [{ role: 'user', text: 'Hi' }],
      context: { company: { name: 'Alpha' } },
    });
    expect(r).toMatchObject({
      text: 'Hello',
      tokens: 42,
      provider: 'gemini',
      model: 'gemini-test',
    });
    expect(url).not.toContain('test-key');
    expect((init!.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key-1234567890');
    const body = JSON.parse(init!.body as string) as {
      systemInstruction: { parts: { text: string }[] };
      contents: unknown[];
    };
    expect(body.systemInstruction.parts[0]!.text).toContain('"name":"Alpha"');
    expect(body.contents).toEqual([{ role: 'user', parts: [{ text: 'Hi' }] }]);
  });

  it('maps HTTP errors to AI_UNAVAILABLE', async () => {
    const fake = (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch;
    await expect(
      new GeminiProvider('test-key-1234567890', 'm', fake).generate({
        task: 'TRANSLATE',
        system: '',
        messages: [],
        context: {},
      }),
    ).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
  });
});
