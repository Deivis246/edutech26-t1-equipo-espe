import React from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router'
import '@fontsource-variable/manrope'
import '@phosphor-icons/web/regular'
import { App } from './App'
import { ConnectionProvider } from './api'
import './styles.css'

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 1000 } },
})

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={client}>
      <ConnectionProvider>
        <BrowserRouter><App /></BrowserRouter>
      </ConnectionProvider>
    </QueryClientProvider>
  </React.StrictMode>,
)
