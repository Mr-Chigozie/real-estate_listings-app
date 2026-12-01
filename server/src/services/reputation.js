import { query } from '../db.js';

// Reputation is built only from verifiable events:
// client-confirmed transactions, completed inspections, eligible reviews, upheld complaints.
export async function agentStats(agentId) {
  const [row] = await query(
    `SELECT
       (SELECT COUNT(*) FROM transactions WHERE agent_id = ? AND status = 'confirmed') AS verified_transactions,
       (SELECT COUNT(*) FROM inspections i JOIN listings l ON l.id = i.listing_id
          WHERE l.owner_id = ? AND i.status = 'completed') AS completed_inspections,
       (SELECT COUNT(*) FROM reviews WHERE agent_id = ? AND status = 'published') AS review_count,
       (SELECT ROUND(AVG(rating), 1) FROM reviews WHERE agent_id = ? AND status = 'published') AS avg_rating,
       (SELECT COUNT(*) FROM reports WHERE agent_id = ? AND status = 'upheld') AS upheld_complaints,
       (SELECT response_minutes FROM users WHERE id = ?) AS response_minutes,
       (SELECT response_rate FROM users WHERE id = ?) AS response_rate`,
    [agentId, agentId, agentId, agentId, agentId, agentId, agentId],
  );
  return {
    verifiedTransactions: Number(row.verified_transactions),
    completedInspections: Number(row.completed_inspections),
    reviewCount: Number(row.review_count),
    avgRating: row.avg_rating === null ? null : Number(row.avg_rating),
    upheldComplaints: Number(row.upheld_complaints),
    // null until there are enough conversations to judge (see jobs/responsiveness.js)
    responseMinutes: row.response_minutes === null ? null : Number(row.response_minutes),
    responseRate: row.response_rate === null ? null : Number(row.response_rate),
  };
}

// Returns 'transaction' | 'inspection' | null
export async function reviewBasis(agentId, reviewerId) {
  const [tx] = await query(
    `SELECT id FROM transactions WHERE agent_id = ? AND client_id = ? AND status = 'confirmed' LIMIT 1`,
    [agentId, reviewerId],
  );
  if (tx) return 'transaction';
  const [insp] = await query(
    `SELECT i.id FROM inspections i JOIN listings l ON l.id = i.listing_id
     WHERE l.owner_id = ? AND i.requester_id = ? AND i.status = 'completed' LIMIT 1`,
    [agentId, reviewerId],
  );
  return insp ? 'inspection' : null;
}
