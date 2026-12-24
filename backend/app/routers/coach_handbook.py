from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from app.dependencies.roles import require_role
from app.models import UserRole

router = APIRouter()

MEDIA_DIR = Path(__file__).resolve().parent.parent / "private" / "handbook"
ALLOWED_CLIPS = frozenset(
    {
        "posreshtane-platforma.mp4",
        "posreshtane-dvama.mp4",
        "posreshtane-servis.mp4",
        "float-podhvarlyane.mp4",
        "float-stena.mp4",
        "float-mrezha.mp4",
        "stoezh-kraka.mp4",
        "gore-race.mp4",
        "gore-grupa.mp4",
        "gore-trener.mp4",
        "otdolu-stena.mp4",
        "otdolu-dvizhenie.mp4",
        "zabivane-stena.mp4",
        "zabivane-podhod.mp4",
        "zabivane-mrezha.mp4",
        "blok-race.mp4",
        "blok-stapki.mp4",
        "blok-topka.mp4",
        "zashtita-pozicii.mp4",
        "zashtita-trener.mp4",
        "zashtita-ataka.mp4",
        "stoezh-popravka.mp4",
        "stoezh-gotov.mp4",
        "stoezh-dvizhenie.mp4",
        "gore-rakete.mp4",
        "gore-chelo.mp4",
        "gore-kontakt.mp4",
        "gore-posoka.mp4",
        "gore-dvoiki.mp4",
        "gore-stena.mp4",
        "gore-razpredelitel.mp4",
        "otdolu-grupa.mp4",
        "otdolu-platforma.mp4",
        "otdolu-kontakt.mp4",
        "otdolu-stena2.mp4",
        "otdolu-red.mp4",
        "posreshtane-grupa.mp4",
        "posreshtane-pozicii.mp4",
        "posreshtane-cel.mp4",
        "posreshtane-kolene.mp4",
        "posreshtane-dvizhenie.mp4",
        "float-red.mp4",
        "float-myasto.mp4",
        "zabivane-start.mp4",
        "zabivane-stapka.mp4",
        "zabivane-sandak.mp4",
        "zabivane-grupa.mp4",
        "zabivane-blok.mp4",
        "zabivane-otskok.mp4",
        "zabivane-zahod.mp4",
        "blok-kraka.mp4",
        "blok-otskok.mp4",
        "blok-linia.mp4",
        "blok-red.mp4",
        "blok-grupa.mp4",
        "blok-race-mrezha.mp4",
        "blok-sandak.mp4",
        "blok-opcia.mp4",
        "blok-gotovnost.mp4",
        "blok-nad-mrezha.mp4",
        "zashtita-gotov.mp4",
        "zashtita-stena.mp4",
        "zashtita-plonj.mp4",
        "zashtita-kontakt.mp4",
        "zashtita-padane.mp4",
        "zashtita-libero.mp4",
        "zashtita-grupa.mp4",
    }
)


@router.get("/media/{clip_name}")
def handbook_media(
    clip_name: str,
    user=Depends(
        require_role(
            UserRole.coach,
            UserRole.club_head_coach,
            UserRole.federation_admin,
            UserRole.platform_admin,
        )
    ),
):
    if clip_name not in ALLOWED_CLIPS:
        raise HTTPException(status_code=404, detail="Clip not found")
    path = MEDIA_DIR / clip_name
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Clip not found")
    return FileResponse(path, media_type="video/mp4")
