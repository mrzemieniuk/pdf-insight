import { describe, expect, it } from 'vitest';
import { apiOrigin, buildCsp, cspPlugin } from './csp.ts';

describe('apiOrigin', () => {
  it('reduces the address to its origin', () => {
    expect(apiOrigin('https://api.example.test/some/path/')).toBe('https://api.example.test');
  });

  it('accepts http only for localhost', () => {
    expect(apiOrigin('http://localhost:8000')).toBe('http://localhost:8000');
    expect(apiOrigin('http://127.0.0.1:8000')).toBe('http://127.0.0.1:8000');
    expect(() => apiOrigin('http://api.example.test')).toThrow(/https/);
  });

  it('fails closed on a missing or malformed address', () => {
    expect(() => apiOrigin(undefined)).toThrow(/not set/);
    expect(() => apiOrigin('   ')).toThrow(/not set/);
    expect(() => apiOrigin('not a url')).toThrow(/valid URL/);
    expect(() => apiOrigin('javascript:alert(1)')).toThrow(/https/);
  });
});

describe('buildCsp', () => {
  const policy = buildCsp('https://api.example.test');

  it('allows connections only to itself and the API', () => {
    expect(policy).toContain("connect-src 'self' https://api.example.test;");
  });

  it('denies everything not listed and allows no inline script or eval', () => {
    expect(policy.startsWith("default-src 'none'")).toBe(true);
    expect(policy).toContain("script-src 'self';");
    expect(policy).not.toMatch(/unsafe-inline|unsafe-eval|\*/);
  });
});

describe('cspPlugin', () => {
  function run(command: 'build' | 'serve', url?: string): unknown {
    const plugin = cspPlugin();
    const hook = plugin.configResolved;
    const config = { command, env: url === undefined ? {} : { VITE_API_URL: url } };
    if (typeof hook !== 'function') {
      throw new Error('configResolved missing');
    }
    void hook.call({} as never, config as never);
    const transform = plugin.transformIndexHtml;
    if (typeof transform !== 'function') {
      throw new Error('transformIndexHtml missing');
    }
    return transform.call({} as never, '', {} as never);
  }

  it('adds the policy as a meta tag in the head of a build', () => {
    const tags = run('build', 'https://api.example.test') as {
      attrs: { content: string };
      injectTo: string;
    }[];
    expect(tags).toHaveLength(1);
    expect(tags[0]?.injectTo).toBe('head-prepend');
    expect(tags[0]?.attrs.content).toContain('https://api.example.test');
  });

  it('stops a build without the API address', () => {
    expect(() => run('build')).toThrow(/VITE_API_URL/);
  });

  it('leaves the dev server without a policy and without the address', () => {
    expect(run('serve')).toEqual([]);
  });
});
