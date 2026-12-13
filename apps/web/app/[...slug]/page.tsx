import SupportAIApp from '@/components/supportai-app'

type Props = { params: Promise<{ slug: string[] }> }

export default async function SectionPage({ params }: Props) {
  const { slug } = await params
  return <SupportAIApp initialPage={slug.join('/')} />
}
