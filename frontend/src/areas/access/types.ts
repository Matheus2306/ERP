export const roleLabels = {
  admin: 'Administrador',
  gerente: 'Gerente',
  caixa: 'Caixa',
  estoque: 'Estoque',
  financeiro: 'Financeiro',
} as const

export type Role = keyof typeof roleLabels

export type SessionUser = {
  id: string
  name: string
  email: string
  role: Role
  profileId: string
  profileName: string
  storeId: number
  storeName: string
}

export type StoreDetails = { name: string }

export type AccessProfile = { id: string; name: string; role: Role }

export type StoreUser = Pick<SessionUser, 'id' | 'name' | 'email' | 'role' | 'profileId' | 'profileName'> & { active: boolean }
