import { copy } from '../../components/copy.ts';

// Los códigos de recuperación, que solo se muestran una vez.
export const Codes = ({ codes }: { codes: string[] }) => (
  <>
    <pre className="access-codes" id="accessCodes">
      {codes.join('\n')}
    </pre>
    <button className="btn" onClick={() => void copy(codes.join('\n'), 'Códigos copiados')}>
      Copiar códigos
    </button>
  </>
);
