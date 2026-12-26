const cookieJar = new Map<string, string>()

export function __setTestCookie(name: string, value: string | null) {
  if (value === null) {
    cookieJar.delete(name)
  } else {
    cookieJar.set(name, value)
  }
}

export function __getTestCookie(name: string): string | undefined {
  return cookieJar.get(name)
}

export function __clearTestCookies() {
  cookieJar.clear()
}

export async function cookies() {
  return {
    get(name: string) {
      const value = cookieJar.get(name)
      return value !== undefined ? { name, value } : undefined
    },
    set(name: string, value: string) {
      cookieJar.set(name, value)
    },
    delete(name: string) {
      cookieJar.delete(name)
    },
  }
}
