const SLUG_RE = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i;

export const parseGitHubRepoSlug = (remoteUrl = '') => {
  const m = SLUG_RE.exec(String(remoteUrl || '').trim());
  return m ? m[1] : '';
};

export const filterGitCommits = (commits = [], query = '') => {
  const list = Array.isArray(commits) ? commits : [];
  const q = String(query || '').trim().toLowerCase();
  if (!q) return list;
  return list.filter((c) => {
    if (c?.graphOnly) return false;
    return [c?.hash, c?.fullHash, c?.subject, c?.author, c?.date, ...(Array.isArray(c?.refs) ? c.refs : [])]
      .filter(Boolean).join(' ').toLowerCase().includes(q);
  });
};

export const filterGitWorktrees = (worktrees = [], query = '') => {
  const list = Array.isArray(worktrees) ? worktrees : [];
  const q = String(query || '').trim().toLowerCase();
  if (!q) return list;
  return list.filter((w) =>
    [w?.name, w?.branch, w?.path, w?.head, w?.detached ? 'detached' : '', w?.isCurrent ? 'current 현재' : '']
      .filter(Boolean).join(' ').toLowerCase().includes(q)
  );
};

export const filterGitPullRequests = (prs = [], query = '', stateFilter = 'all') => {
  const list = Array.isArray(prs) ? prs : [];
  const q = String(query || '').trim().toLowerCase();
  const sf = String(stateFilter || 'all').toLowerCase();
  return list.filter((pr) => {
    const st = String(pr?.state || 'OPEN').toUpperCase();
    if (sf === 'open' && st !== 'OPEN') return false;
    if (sf === 'closed' && st === 'OPEN') return false;
    if (!q) return true;
    return [`#${pr?.number}`, pr?.title, pr?.headRef, pr?.baseRef, pr?.author, st, pr?.isDraft ? 'draft' : '']
      .filter(Boolean).join(' ').toLowerCase().includes(q);
  });
};

export const filterGitIssues = (issues = [], query = '', stateFilter = 'all') => {
  const list = Array.isArray(issues) ? issues : [];
  const q = String(query || '').trim().toLowerCase();
  const sf = String(stateFilter || 'all').toLowerCase();
  return list.filter((iss) => {
    const st = String(iss?.state || 'OPEN').toUpperCase();
    if (sf === 'open' && st !== 'OPEN') return false;
    if (sf === 'closed' && st === 'OPEN') return false;
    if (!q) return true;
    return [`#${iss?.number}`, iss?.title, iss?.author, st, ...(Array.isArray(iss?.labels) ? iss.labels : [])]
      .filter(Boolean).join(' ').toLowerCase().includes(q);
  });
};

export const summarizeGitOverview = (gitData, query = '') => {
  if (!gitData || !gitData.isRepo) {
    return {
      isRepo: false,
      branch: '',
      ahead: 0,
      behind: 0,
      repoLabel: '',
      commitTotal: 0,
      recentCommits: [],
      worktreeTotal: 0,
      openPrCount: 0,
      openIssueCount: 0,
      hasMatch: false,
    };
  }
  const commits = filterGitCommits(gitData.commits || [], query).filter((c) => !c?.graphOnly);
  const worktrees = filterGitWorktrees(gitData.worktrees || [], query);
  const prs = filterGitPullRequests(gitData.prs || [], query, 'all');
  const issues = filterGitIssues(gitData.issues || [], query, 'all');
  const openPrs = (gitData.prs || []).filter((p) => String(p?.state || '').toUpperCase() === 'OPEN');
  const openIssues = (gitData.issues || []).filter((i) => String(i?.state || '').toUpperCase() === 'OPEN');
  const searching = Boolean(String(query || '').trim());
  const branchHit = searching && [gitData.branch, gitData.repoSlug, gitData.repoName]
    .filter(Boolean).join(' ').toLowerCase().includes(String(query).trim().toLowerCase());
  return {
    isRepo: true,
    branch: gitData.branch || '',
    ahead: gitData.ahead || 0,
    behind: gitData.behind || 0,
    repoLabel: gitData.repoSlug || gitData.repoName || '',
    commitTotal: commits.length,
    recentCommits: commits.slice(0, 3),
    worktreeTotal: searching ? worktrees.length : (gitData.worktrees || []).length,
    prTotal: prs.length,
    issueTotal: issues.length,
    openPrCount: openPrs.length,
    openIssueCount: openIssues.length,
    hasMatch: !searching || branchHit || commits.length > 0 || worktrees.length > 0 || prs.length > 0 || issues.length > 0,
  };
};
