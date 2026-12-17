const { pool } = require('./index');

async function recordSignup(email, signupType) {
  const result = await pool.query(
    `INSERT INTO notification_signups (email, signup_type) VALUES ($1, $2) RETURNING id`,
    [email, signupType]
  );
  return result.rows[0];
}

module.exports = { recordSignup };
