// The phone app downloads each computer's screens and keeps them on disk; here they come with this page.
const store = {
  readUpdateFailures: () => Promise.resolve([]),
  forgetHostUpdateFailures: () => Promise.resolve(),
  deleteHostCache: () => Promise.resolve()
}

export const processGenerationStore = () => store
