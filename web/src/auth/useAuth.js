import { create } from 'zustand'

const store = create((set) => ({
  token: localStorage.getItem('pp_token') || null,
  user: JSON.parse(localStorage.getItem('pp_user') || 'null'),
  setAuth: (token, user) => {
    localStorage.setItem('pp_token', token)
    localStorage.setItem('pp_user', JSON.stringify(user || null))
    set({ token, user })
  },
  logout: () => {
    localStorage.removeItem('pp_token')
    localStorage.removeItem('pp_user')
    set({ token: null, user: null })
  }
}))

export function useAuth() {
  return store()
}
