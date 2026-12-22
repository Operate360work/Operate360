from django.db import models
from django.db.models.functions import Lower
from django.contrib.auth.models import AbstractBaseUser, PermissionsMixin
from apps.core.models import BaseModel
from .managers import UserManager


class User(
    AbstractBaseUser,
    PermissionsMixin,
    BaseModel
):

    email = models.EmailField(
        unique=True,
        max_length=254,
    )

    full_name = models.CharField(
        max_length=150,
    )

    is_platform_admin = models.BooleanField(
        default=False,
    )

    is_staff = models.BooleanField(
        default=False,
    )

    is_active = models.BooleanField(
        default=True,
    )

    objects = UserManager()

    USERNAME_FIELD = "email"

    REQUIRED_FIELDS = ["full_name"]

    class Meta:

        db_table = "ubos_users"

        ordering = ["-created_at"]

        constraints = [
            models.UniqueConstraint(
                Lower("email"),
                name="ubos_unique_email_ci",
            ),
        ]

    def save(self, *args, **kwargs):

        self.email = self.email.strip().lower()

        super().save(*args, **kwargs)

    def __str__(self):

        return self.email
