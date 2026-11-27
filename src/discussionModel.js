export const DISCUSSION_KEY = 'ap_lecture_discussions_v1'
export const emptyDiscussion = () => ({threads: [], comments: [], votes: {}, reports: []})
export function changeVote(votes, commentId, actorId, value) {
  const current = votes[commentId] || {}
  const next = {...current}
  if (current[actorId] === value) delete next[actorId]
  else next[actorId] = value
  return {...votes, [commentId]: next}
}
export function voteCount(votes, commentId, value) {
  return Object.values(votes[commentId] || {}).filter(v => v === value).length
}
export function addReport(reports, report) {
  if (reports.some(r => r.commentId === report.commentId && r.actorId === report.actorId)) return reports
  return [...reports, report]
}
