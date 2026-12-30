'use client'

import StatusBookListPage from '@/components/StatusBookListPage'

export default function PausedBooksPage() {
  return (
    <StatusBookListPage
      status="paused"
      title="Paused Books"
      emptyTitle="No paused books"
      emptyDescription="Books you set aside temporarily to resume later will appear here."
      loadingLabel="Loading paused books..."
    />
  )
}
