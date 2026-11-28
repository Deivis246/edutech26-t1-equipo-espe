import { useTeacherProfile } from '../api'
import { ErrorBox, Icon, Loading, PageTitle, SectionTitle } from '../components'

export function TeacherProfile() {
  const profile = useTeacherProfile()
  if (profile.isPending) return <Loading label="Cargando perfil docente…" />
  if (!profile.data) return <ErrorBox error={profile.error} />

  const { display_name, role, institution, department, email, phone_extension } = profile.data
  return <div className="stack page-stack">
    <div className="teacher-profile-heading">
      <span className="teacher-profile-avatar"><Icon name="chalkboard-teacher" /></span>
      <PageTitle title={display_name} detail={role} />
    </div>
    <div className="cards-grid">
      <section className="surface padded stack" aria-label="Información profesional">
        <SectionTitle title="Información profesional" />
        <dl className="detail-grid">
          <div><dt>Institución</dt><dd>{institution}</dd></div>
          <div><dt>Área</dt><dd>{department}</dd></div>
        </dl>
      </section>
      <section className="surface padded stack" aria-label="Contacto">
        <SectionTitle title="Contacto" />
        <dl className="detail-grid">
          <div><dt>Correo institucional</dt><dd>{email}</dd></div>
          <div><dt>Extensión telefónica</dt><dd>{phone_extension}</dd></div>
        </dl>
      </section>
    </div>
    <small className="muted">Perfil de demostración con datos ficticios.</small>
  </div>
}
