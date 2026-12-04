import { SignIn } from '../../_components/SignIn'

export const metadata = { title: 'Tenant sign-in — PropMan' }

export default async function PortalLoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams
  return <SignIn who="tenant" error={error} />
}
