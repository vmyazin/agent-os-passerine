import { ButtonLink } from './button';

export function AddProjectLink() {
  return (
    <ButtonLink className="add-project" href="/setup">
      <span aria-hidden="true">+</span> Add project
    </ButtonLink>
  );
}
