declare module "virtual:place-names" {
  const places: readonly { id: string; name: string; district: string }[];
  export default places;
}
