// The browser keeps no files of its own: attachments are Blobs, and documents open in a new tab.
class NoFile {
  readonly exists = false
  readonly uri = ''
  readonly size = 0
  delete(): void {}
  create(): void {}
  write(): void {}
  list(): never[] {
    return []
  }
  text(): Promise<string> {
    return Promise.resolve('')
  }
  textSync(): string {
    return ''
  }
}

export { NoFile as Directory, NoFile as File }
export const FileMode = { ReadOnly: 'r', WriteOnly: 'w', ReadWrite: 'rw', Append: 'a' }
export const Paths = { cache: new NoFile(), document: new NoFile() }
