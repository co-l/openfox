// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ScriptsModal } from './ScriptsModal'

const { mockCreateScript, mockUpdateScript, mockDeleteScript, mockScriptRefresh, mockRunScript } = vi.hoisted(() => ({
  mockCreateScript: vi.fn(async (_script: unknown) => ({ success: true })),
  mockUpdateScript: vi.fn(async () => ({ success: true })),
  mockDeleteScript: vi.fn(async () => ({ success: true })),
  mockScriptRefresh: vi.fn(async () => ({
    metadata: { id: 'jira-setup', name: 'Jira setup', timeout: 90000 },
    command: './scripts/jira-setup.sh',
  })),
  mockRunScript: vi.fn(async () => ({ exitCode: 0, stdout: 'assigned\n', stderr: '', success: true })),
}))

vi.mock('../../lib/scripts-actions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/scripts-actions')>()
  return {
    ...actual,
    createScript: mockCreateScript,
    updateScript: mockUpdateScript,
    deleteScript: mockDeleteScript,
    runScript: mockRunScript,
  }
})

const { mockResourceState } = vi.hoisted(() => ({
  mockResourceState: {
    data: { defaults: [], userItems: [], projectItems: [] } as {
      defaults: unknown[]
      userItems: unknown[]
      projectItems: unknown[]
    },
    loading: false,
    error: undefined,
    refresh: vi.fn(),
  },
}))

vi.mock('../../hooks/useResource', () => ({
  useResource: () => mockResourceState,
}))

vi.mock('../../lib/resources', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/resources')>()
  return {
    ...actual,
    scriptResource: { refresh: mockScriptRefresh, invalidate: vi.fn() },
  }
})

describe('ScriptsModal', () => {
  afterEach(cleanup)

  beforeEach(() => {
    vi.clearAllMocks()
    mockResourceState.data = { defaults: [], userItems: [], projectItems: [] }
  })

  it('shows the empty state when no script exists', () => {
    render(<ScriptsModal isOpen onClose={() => {}} />)
    expect(screen.getByText('No scripts created yet.')).toBeTruthy()
  })

  it('creates a script with a command and an optional timeout', async () => {
    render(<ScriptsModal isOpen onClose={() => {}} projectDir="/workdir" />)

    fireEvent.click(screen.getByRole('button', { name: '+ New' }))
    fireEvent.change(screen.getByPlaceholderText('Jira setup'), { target: { value: 'Jira setup' } })
    fireEvent.change(screen.getByPlaceholderText('./scripts/jira-setup.sh {{issue}}'), {
      target: { value: './scripts/jira-setup.sh {{issue}}' },
    })
    fireEvent.change(screen.getByPlaceholderText('60000'), { target: { value: '90000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(mockCreateScript).toHaveBeenCalledTimes(1))
    expect(mockCreateScript.mock.calls[0]![0]).toEqual({
      metadata: { id: 'jira-setup', name: 'Jira setup', timeout: 90000 },
      command: './scripts/jira-setup.sh {{issue}}',
    })
  })

  it('refuses to save without a command', () => {
    render(<ScriptsModal isOpen onClose={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: '+ New' }))
    fireEvent.change(screen.getByPlaceholderText('Jira setup'), { target: { value: 'No command' } })
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('rejects a non-positive timeout', async () => {
    render(<ScriptsModal isOpen onClose={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: '+ New' }))
    fireEvent.change(screen.getByPlaceholderText('Jira setup'), { target: { value: 'Bad timeout' } })
    fireEvent.change(screen.getByPlaceholderText('./scripts/jira-setup.sh {{issue}}'), {
      target: { value: 'echo hi' },
    })
    fireEvent.change(screen.getByPlaceholderText('60000'), { target: { value: '-5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Timeout must be a positive number.')).toBeTruthy()
    expect(mockCreateScript).not.toHaveBeenCalled()
  })

  it('lists user scripts in their own section', () => {
    mockResourceState.data = {
      defaults: [],
      userItems: [{ id: 'jira-setup', name: 'Jira setup', description: 'Assigns the issue' }],
      projectItems: [],
    }
    render(<ScriptsModal isOpen onClose={() => {}} />)

    expect(screen.getByText('Jira setup')).toBeTruthy()
    expect(screen.getByText('Assigns the issue')).toBeTruthy()
  })

  it('runs a script without printing its output in the modal', async () => {
    mockResourceState.data = {
      defaults: [],
      userItems: [{ id: 'jira-setup', name: 'Jira setup' }],
      projectItems: [],
    }
    render(<ScriptsModal isOpen onClose={() => {}} projectDir="/workdir" />)

    fireEvent.click(screen.getByRole('button', { name: 'Run' }))

    await waitFor(() => expect(mockRunScript).toHaveBeenCalledWith('jira-setup', '/workdir', undefined, undefined))
    // The run is echoed into the conversation server-side — the modal stays a list.
    expect(screen.queryByText(/assigned/)).toBeNull()
  })

  it('opens the input modal instead of running when the script declares inputs', async () => {
    mockScriptRefresh.mockResolvedValueOnce({
      metadata: { id: 'jira-setup', name: 'Jira setup', timeout: 90000 },
      command: 'jira assign {{issue}}',
    })
    mockResourceState.data = {
      defaults: [],
      userItems: [{ id: 'jira-setup', name: 'Jira setup' }],
      projectItems: [],
    }
    render(<ScriptsModal isOpen onClose={() => {}} projectDir="/workdir" />)

    fireEvent.click(screen.getByRole('button', { name: 'Run' }))

    expect(await screen.findByText('Run: Jira setup')).toBeTruthy()
    expect(mockRunScript).not.toHaveBeenCalled()

    fireEvent.change(screen.getAllByRole('textbox').at(-1)!, { target: { value: 'ABC-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Run script' }))

    await waitFor(() =>
      expect(mockRunScript).toHaveBeenCalledWith('jira-setup', '/workdir', { issue: 'ABC-1' }, undefined),
    )
  })

  it('pre-fills the edit form from the stored script', async () => {
    mockResourceState.data = {
      defaults: [],
      userItems: [{ id: 'jira-setup', name: 'Jira setup' }],
      projectItems: [],
    }
    render(<ScriptsModal isOpen onClose={() => {}} projectDir="/workdir" initialEditId="jira-setup" />)

    await waitFor(() => expect(screen.getByPlaceholderText('Jira setup')).toHaveValue('Jira setup'))
    expect(screen.getByPlaceholderText('./scripts/jira-setup.sh {{issue}}')).toHaveValue('./scripts/jira-setup.sh')
  })
})
