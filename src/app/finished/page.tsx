'use client'

import StatusBookListPage from '@/components/StatusBookListPage'

export default function FinishedBooksPage() {
  return (
    <StatusBookListPage
      status="finished"
      title="Finished Books"
      emptyTitle="No finished books yet"
      emptyDescription="Books you finish reading will be collected here."
      loadingLabel="Loading finished books..."
    />
  )
}
