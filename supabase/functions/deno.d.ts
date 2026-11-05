declare module "https://*" {
  const content: any;
  export default content;
  export const createClient: any;
  export const Webhook: any;
}

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response>) => void;
  env: {
    get: (key: string) => string | undefined;
  };
};
