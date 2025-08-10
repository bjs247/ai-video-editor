const express = require('express')
const { v4: uuidv4 } = require('uuid')
const { db } = require('../lib/db')
const { signToken, hashPassword, comparePassword } = require('../lib/auth')

const authRouter = express.Router()

const q = {
  getUserByEmail: db.prepare(`SELECT * FROM users WHERE email = ?`),
  insertUser: db.prepare(`INSERT INTO users (id, email, passwordHash, name, createdAt) VALUES (?, ?, ?, ?, ?)`)
}

authRouter.post('/register', (req, res) => {
  const { email, password, name } = req.body || {}
  if (!email || !password) return res.status(400).json({ error: 'email and password are required' })
  const existing = q.getUserByEmail.get(email)
  if (existing) return res.status(409).json({ error: 'email already registered' })

  const id = uuidv4()
  const now = new Date().toISOString()
  q.insertUser.run(id, email, hashPassword(password), name || '', now)
  const token = signToken({ id, email })
  res.json({ token, user: { id, email, name: name || '' } })
})

authRouter.post('/login', (req, res) => {
  const { email, password } = req.body || {}
  const user = q.getUserByEmail.get(email || '')
  if (!user) return res.status(401).json({ error: 'invalid credentials' })
  if (!comparePassword(password || '', user.passwordHash)) return res.status(401).json({ error: 'invalid credentials' })
  const token = signToken(user)
  res.json({ token, user: { id: user.id, email: user.email, name: user.name } })
})

module.exports = { authRouter }
