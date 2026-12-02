import { SignIn } from '../_components/SignIn'

export const metadata = { title: 'Sign in — PropMan' }

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams
  return <SignIn who="landlord" error={error} />
}
