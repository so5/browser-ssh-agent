import { describe, expect, it } from 'vitest';
// @ts-expect-error the script of the CI has no type declarations
import { compareCoverage, fromCoveralls, fetchCoveralls, hasCoveralls, findBaseline } from '../.github/scripts/coverageGate.mjs';

const summary = (lines: unknown, branches: unknown)=>{
  return { total: { lines: { pct: lines }, branches: { pct: branches } } };
};
const answer = (status: number, body?: unknown)=>{
  return async ()=>{ return { ok: status === 200, status, json: async ()=>{ return body; } }; };
};

describe('coverage gate of the CI', ()=>{
  it('should accept the same coverage or an increase', ()=>{
    expect(compareCoverage(summary(88.43, 90.29), summary(88.43, 90.29)).decreased).to.deep.equal([]);
    expect(compareCoverage(summary(88.43, 90.29), summary(88.51, 90.46)).decreased).to.deep.equal([]);
  });
  it('should report a decrease of the line or the branch coverage', ()=>{
    expect(compareCoverage(summary(88.43, 90.29), summary(88.42, 90.29)).decreased).to.deep.equal(['lines']);
    expect(compareCoverage(summary(88.43, 90.29), summary(89, 90)).decreased).to.deep.equal(['branches']);
  });
  it('should throw if a summary has no number, instead of accepting it', ()=>{
    expect(()=>{
      compareCoverage(summary(88.43, 90.29), summary('Unknown', 90.29));
    }).to.throw('lines');
  });
  it('should compute the percentages of a build of Coveralls as c8 does', async ()=>{
    const build = { covered_lines: 2393, relevant_lines: 2706, covered_branches: 549, relevant_branches: 608 };
    expect(await fetchCoveralls('a', answer(200, build))).to.deep.equal(summary(88.43, 90.29));
    expect(fromCoveralls(build)).to.deep.equal(summary(88.43, 90.29));
  });
  it('should use the newest commit which has a result', async ()=>{
    const results: Record<string, string> = { b: 'of b', c: 'of c' };
    const found = await findBaseline(['a', 'b', 'c'], async (sha: string)=>{ return results[sha] ?? null; });
    expect(found).to.deep.equal({ sha: 'b', summary: 'of b' });
    expect(await findBaseline(['a'], async ()=>{ return null; })).to.equal(null);
  });
  it('should take a 404 of Coveralls as no result', async ()=>{
    expect(await fetchCoveralls('a', answer(404))).to.equal(null);
    expect(await hasCoveralls('o/r', answer(404))).to.equal(false);
    expect(await hasCoveralls('o/r', answer(200, {}))).to.equal(true);
  });
  it('should throw on another error of Coveralls instead of using an older result', async ()=>{
    let error: Error | undefined;
    await fetchCoveralls('a', answer(503)).catch((e: Error)=>{
      error = e;
    });
    expect(error?.message).to.contain('503');
  });
});
