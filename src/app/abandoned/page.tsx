'use client'

import StatusBookListPage from '@/components/StatusBookListPage'

export default function AbandonedBooksPage() {
  return (
    <StatusBookListPage
      status="abandoned"
      title="Books I've Given Up Reading"
      emptyTitle="No abandoned books"
      emptyDescription="Books you decide not to finish will stay archived here with your notes and quotes."
      loadingLabel="Loading abandoned books..."
    />
  )
}
