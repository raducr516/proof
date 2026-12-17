// Preloaded through NODE_OPTIONS when Proof runs a package script. The test
// runner has read its reporter by now, so the options Proof added stop here:
// tests that start their own `node --test` see the user's environment.
const own = process.env.PROOF_NODE_OPTIONS
if (own !== undefined && process.execArgv.includes('--test')) {
  if (own) process.env.NODE_OPTIONS = own
  else delete process.env.NODE_OPTIONS
  delete process.env.PROOF_NODE_OPTIONS
}
