export type Me = {
  userId: string | null;
  email?: string;
  csrf?: string;
  access: boolean;
  demo: boolean;
  mock: boolean;
};
export async function api<T>(
  path: string,
  options: RequestInit = {},
  csrf?: string,
): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    ...options,
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(csrf ? { "x-csrf-token": csrf } : {}),
      ...options.headers,
    },
  });
  const data = await response.json();
  if (!response.ok)
    throw Object.assign(
      new Error(data.error || "Не удалось выполнить запрос"),
      { status: response.status, data },
    );
  return data;
}
export const TEASER =
  "В тот вечер я дважды проехал мимо дома девушки, на которой хотел жениться. Оба раза рядом со мной сидела другая.";
